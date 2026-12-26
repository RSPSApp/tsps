const { hasKey } = require("../../items/KeyAvailability");
/**
 * Shield of Arrav, as the revision 243 captures ShieldOfArrav-BlackArmGang ("BA") and
 * ShieldOfArrav-PhoenixGang ("PH") play it; ticks below are theirs. Evidence and gaps:
 * docs/quests/shield-of-arrav/README.md.
 */
module.exports = function registerShieldOfArravQuest(api) {
  const { giveReward } = require("../QuestRuntime");
  const { Item, Area, Boundary, NpcDefinition, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, ItemStatementDialogue, StatementDialogue, NpcDialogue, PlayerDialogue, DialogueChainBuilder, Animation, GameObject, TaskManager, CountdownTask } = api.core;
  const { registerQuest, startTranscript, openBook, questStartMessage } = require("../QuestRuntime");
  const { buildJournal: journalLines } = require("../shieldofarrav/Journal.ShieldOfArrav");
  const CHATHEADS = require("../data/shield-of-arrav-chatheads.json").talks;

  const VARP_SHIELD_OF_ARRAV = 145;
  const VARP_BLACK_ARM_GANG = 146;
  const BOOK_PAGES = require("../data/shield-of-arrav-book.json");
  const CERTIFICATE_INTERFACE = 526;
  const CERTIFICATE_TEXT = "The bearer of this certificate has brought half of the legendary Shield of Arrav to me, Haig Halen, Curator of the Varrock Museum. I have examined the shield and am satisfied as to its authenticity. I recommend to His Majesty, King Roald III, that the bearer is rewarded as per Proclimation 262 of the year 143 of the 5th Age, by King Roald II.";

  /** The VTAM plaque's interface, all in the cache (rsprox 3218 tick 96, local 1001349 tick 597); close is component 3. */
  const PLAQUE_INTERFACE = 531;
  /** The intelligence report (PH1242): interface `note`, line1 is component 5 and close component 3. */
  const NOTE_INTERFACE = 291;
  const NOTE_FIRST_LINE = 5;
  const REPORT_LINES = [
    "", "Intelligence Report", "",
    "There is an archeologist with mining equipment hanging",
    "around the statue outside of the city. Could she be on to",
    "a hidden treasure buried near the statue?",
    "",
    "A new channel has been dug and a barge has been",
    "assembled near the digsite. The Varrock museum seems",
    "to be paying for it. Could they have information about",
    "new treasures?",
    "",
  ];

  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 1;
  const STAGE_READ_BOOK = 2;
  const STAGE_GANG_TASK = 3;
  const STAGE_JOINED_GANG = 4;
  const STAGE_CERTIFICATE = 6;
  const STAGE_COMPLETE = 7;

  const BOOK_ID = ItemIdentifiers.BOOK;
  const KEY_ID = ItemIdentifiers.WEAPON_STORE_KEY;
  const REPORT_ID = ItemIdentifiers.INTEL_REPORT;
  const PHOENIX_HALF_ID = ItemIdentifiers.BROKEN_SHIELD;
  const BLACKARM_HALF_ID = ItemIdentifiers.BROKEN_SHIELD_2;
  const CROSSBOW_ID = ItemIdentifiers.PHOENIX_CROSSBOW;
  const CERTIFICATE_ID = ItemIdentifiers.CERTIFICATE;
  const PHOENIX_CERT_ID = ItemIdentifiers.HALF_CERTIFICATE;
  const BLACKARM_CERT_ID = ItemIdentifiers.HALF_CERTIFICATE_2;
  const HANDOVER_ITEM_IDS = new Set([KEY_ID, CROSSBOW_ID, PHOENIX_CERT_ID, BLACKARM_CERT_ID]);
  const COINS_ID = ItemIdentifiers.COINS;
  /** The coin piles live's boxes draw: coins_1 for one (BA398), coins_5 for 20 (PH948). */
  const ONE_COIN_PICTURE = 30327;
  const COINS_PICTURE = 999;
  const LAMP_ID = require("../../items/QuestRewardLamps.plugin").LAMP_IDS.SHIELD_OF_ARRAV;

  // Reference cache ids the generated NpcIdentifiers enum has no member for
  // (grep by number found nothing); kept as named constants.
  const RELDO_REFERENCE_NPC_ID = 6203;
  const WEAPONSMASTER_REFERENCE_NPC_ID = 5211;
  const JONNY_REFERENCE_NPC_ID = 5213;

  const RELDO_NPC_IDS = new Set([RELDO_REFERENCE_NPC_ID, NpcIdentifiers.RELDO, NpcIdentifiers.RELDO_2]);
  const BARAEK_NPC_IDS = new Set([NpcIdentifiers.BARAEK, NpcIdentifiers.BARAEK_2]);
  const CHARLIE_NPC_ID = NpcIdentifiers.CHARLIE_THE_TRAMP;
  const KATRINE_NPC_ID = NpcIdentifiers.KATRINE;
  const STRAVEN_NPC_ID = NpcIdentifiers.STRAVEN;
  const WEAPONSMASTER_NPC_IDS = new Set([WEAPONSMASTER_REFERENCE_NPC_ID, NpcIdentifiers.WEAPONSMASTER]);
  const CURATOR_NPC_ID = NpcIdentifiers.CURATOR_HAIG_HALEN;
  const KING_ROALD_NPC_IDS = new Set([
    NpcIdentifiers.KING_ROALD,
    NpcIdentifiers.KING_ROALD_3,
    NpcIdentifiers.KING_ROALD_5,
    NpcIdentifiers.KING_ROALD_6,
    NpcIdentifiers.KING_ROALD_7,
  ]);
  const JONNY_NPC_IDS = new Set([JONNY_REFERENCE_NPC_ID, NpcIdentifiers.JONNY_THE_BEARD, NpcIdentifiers.JONNY_THE_BEARD_2]);

  const BOOKCASE_ID = ObjectIdentifiers.BOOKCASE_10;
  const PLAQUE_ID = api.core.CacheDefinitions.getLocId("qip_soa_vtam_corporation_sign");
  /** Each gang's half of the shield: where it lies, and the sounds of opening and finding (PH1353, BA1238). */
  const PHOENIX_CACHE = {
    phoenix: true, shut: ObjectIdentifiers.CHEST_11, open: ObjectIdentifiers.CHEST_12, half: PHOENIX_HALF_ID,
    openSound: 52, findSound: 51, variant: "phoenix-gang-searching-the-phoenix-gang-s-chest", npc: NpcIdentifiers.STRAVEN,
    // The Wiki's text for a full inventory.
    fullText: "You open the chest and find half of a shield inside, but you don't have enough room to take it.",
  };
  const BLACKARM_CACHE = {
    phoenix: false, shut: ObjectIdentifiers.CUPBOARD_12, open: ObjectIdentifiers.CUPBOARD_13, half: BLACKARM_HALF_ID,
    openSound: 58, findSound: 57, variant: "black-arm-gang-searching-the-black-arm-gang-s-cupboard", npc: NpcIdentifiers.KATRINE,
    // Ours: the Wiki has this text for the chest only.
    fullText: "You open the cupboard and find half of a shield inside, but you don't have enough room to take it.",
  };
  const OPEN_CACHE_ANIMATION = 536;
  const PICK_UP_SOUND = 2582;
  const LOCKED_SOUND = 2402;
  const COMBINE_SOUND = 1413;
  const WEAPON_STORE_DOOR_ID = ObjectIdentifiers.DOOR_70;
  const BLACKARM_DOOR_ID = ObjectIdentifiers.DOOR_71;
  const PHOENIX_HIDEOUT_DOOR_ID = ObjectIdentifiers.DOOR_69;

  const GANG_PHOENIX = 1;
  const GANG_BLACKARM = 2;

  const GANG_ATTRIBUTE = "shield-of-arrav.gang";
  const PHOENIX_LOCATION_ATTRIBUTE = "shield-of-arrav.phoenix-location-known";
  const CHARLIE_PAID_ATTRIBUTE = "shield-of-arrav.charlie-paid";
  const CHARLIE_MET_ATTRIBUTE = "shield-of-arrav:charlie-met";
  const RELDO_MET_ATTRIBUTE = "shield-of-arrav.reldo-met";

  const SHIELDOFARRAV_VARBIT = 13716;
  const RELDO_MET_VARBIT = 11509;
  const CHARLIE_MET_VARBIT = 11510;
  const CHARLIE_PAID_VARBIT = 11511;
  const WEAPONSMASTER_DEAD_VARBIT = 11513;
  const SHIELD_GIVEN_VARBIT = 11514;
  const STRAVEN_TRAMP_CHAT_VARBIT = 11515;
  const STRAVEN_SHIELD_CHAT_VARBIT = 11516;
  const LAMP_USED_VARBIT = 16795;
  const CHARLIE_FULL_PAYMENT = 10;

  const DIRECTIONS_ATTRIBUTE = "shield-of-arrav:reldo-directions";
  const PHOENIX_TASK_ATTRIBUTE = "shield-of-arrav:phoenix-task";
  const BLACKARM_TASK_ATTRIBUTE = "shield-of-arrav:black-arm-task";

  const WEAPONSMASTER_DEAD_ATTRIBUTE = "shield-of-arrav:weaponsmaster-dead";
  const STRAVEN_TRAMP_CHAT_ATTRIBUTE = "shield-of-arrav:straven-tramp-chat";
  const STRAVEN_SHIELD_CHAT_ATTRIBUTE = "shield-of-arrav:straven-shield-chat";
  /** 0 for a completion from before the lamp was tracked, 1 while the lamp is unused, 2 once it is used. */
  const LAMP_ATTRIBUTE = "shield-of-arrav:lamp";
  const LAMP_OWED = 1;
  const LAMP_USED = 2;

  const TAIL_OF_TWO_CATS_QUEST_KEY = "a_tail_of_two_cats";
  const TAIL_OF_TWO_CATS_RELDO_STAGES = new Set([4, 5]);

  const PAGE = "Shield of Arrav";
  const START_HOOK = "quest:shield-of-arrav:start";

  // Transcript step ids. Message steps keep handled=false so their text still
  // shows; action-type steps are consumed with handled=true.
  const BARAEK_COINS_TEXT = "You give 20 coins to Baraek.";
  const CHARLIE_COIN_TEXT = "You give a coin to Charlie.";
  const CHARLIE_COIN_ACTION = "SPAjYU"; // his own page's "(Player gives Charlie 1 coin.)"
  const CHARLIE_PAYMENTS = new Map([["You give ten coins to Charlie.", CHARLIE_FULL_PAYMENT], ["You give five coins to Charlie.", 5]]);
  /** The first five coins buy nothing yet, and live's one bit (11511) can't remember them for a later talk. */
  const CHARLIE_FIRST_FIVE_MESSAGE = "4B02GK";
  const STRAVEN_KEY_MESSAGE = "G02Ai7";
  const STRAVEN_LOST_KEY_MESSAGES = new Set(["zyd3U3", "xWwA_D"]);
  const KATRINE_HANDIN_MESSAGE = "i8Y3sS";
  const STRAVEN_SHOW_MESSAGE = "yTjspJ";
  const CURATOR_CERT_MESSAGE = "uVC1_f";
  const CURATOR_REPLACE_MESSAGE = "g7REXu";
  const CURATOR_SHIELD_VARIANT = "finishing-up-talking-to-curator-haig-halen";
  const CURATOR_REPLACE_VARIANT = "finishing-up-talking-to-the-curator-again-after-giving-him-the-shield-half";
  const KING_COMPLETE_ACTION = "25_j1f";
  const BOOKCASE_FIND_MESSAGE = "SIJP5j";
  const CACHE_FIND_MESSAGES = new Map([["1Bl-Ee", PHOENIX_CACHE], ["OVz4IP", BLACKARM_CACHE]]);
  const CACHE_EMPTY_MESSAGES = new Set(["J-Hv6T", "fxdAOt"]);
  const CACHE_FIND_CONDITIONS = new Map([["PCs1ps", PHOENIX_CACHE], ["T17vKO", BLACKARM_CACHE]]);
  /** A full inventory is answered before the transcript starts (openCache). */
  const CACHE_FULL_CONDITIONS = new Set(["JaT1Z6", "Vl3BPs"]);
  const CACHE_EMPTY_CONDITIONS = new Map([["e9Vp8e", PHOENIX_CACHE], ["ZP1-L8", BLACKARM_CACHE]]);
  const CURATOR_SHOW_MESSAGE = "qmfYSC";
  const KING_SHOW_MESSAGE = "kE3cQ-";
  const KING_SHOW_HALF_MESSAGE = "NZqVr2";
  const KING_CERTIFICATE_VARIANT = "finishing-up-talking-to-king-roald-with-a-full-certificate";
  /** rsprox 1710: the completion scroll shows the Phoenix crossbow picture item. */
  const SCROLL_ITEM_ID = 11165;
  const WEAPONMASTER_ATTACK_STEP = "12WBZW";

  let quest;
  let groundItems;

  const reldoFirstTalk = new WeakMap();
  const pendingStart = new WeakSet();
  const pendingKatrineTask = new WeakSet();
  const charlieFirstAsk = new WeakMap();
  const openingCache = new WeakSet();
  const unlockingStore = new WeakSet();
  const DIG_SITE_LETTER_STAGE = 1;
  const CURATOR_SHIELD_OPTION = "I'm here about the Shield of Arrav.";

  const attr = (player, key) => Number(player.getAttribute(key)) || 0;
  const questStage = (player, key) => {
    const request = { player, key, stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    return Number.isInteger(request.stage) ? request.stage : null;
  };
  const tailOfTwoCatsOwnsReldo = (player) =>
    TAIL_OF_TWO_CATS_RELDO_STAGES.has(questStage(player, TAIL_OF_TWO_CATS_QUEST_KEY));
  /** The Golem's statuette conversation owns the curator while it runs (the-golem:curator-step). */
  const theGolemOwnsCurator = (player) => {
    const request = { player, active: false };
    api.emitCustomEvent("the-golem:curator-step", request);
    return request.active === true;
  };
  /**
   * The Wiki lets a player ask for half-certificates as often as they like. Ours: with one in hand, he is left to
   * The Dig Site's letter and, once that quest is done, to Bone Voyage and his own page, whose menu then has the
   * shield talk as an option (offerCuratorShield). The wait for a partner would otherwise hold them up.
   */
  const curatorGivesMoreHalves = (player) => {
    const own = ownShieldAndCert(player);
    if (!own || quest.getStage(player) !== STAGE_CERTIFICATE) return false;
    if (!hasItem(player, CERTIFICATE_ID) && !hasItem(player, own.half)) return true;
    return questStage(player, "the_dig_site") !== DIG_SITE_LETTER_STAGE && !questComplete(player, "the_dig_site");
  };
  const questComplete = (player, key) => {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  };
  const charliePaid = (player) => {
    const value = player.getAttribute(CHARLIE_PAID_ATTRIBUTE);
    return value === true ? CHARLIE_FULL_PAYMENT : Number(value) || 0;
  };
  const gang = (player) => attr(player, GANG_ATTRIBUTE);
  const gangChosen = (player) => gang(player) !== 0;
  const isPhoenix = (player) => gang(player) === GANG_PHOENIX;
  const joinedGang = (player) => gangChosen(player) && quest.getStage(player) >= STAGE_JOINED_GANG;
  /** A completion not played through (league quest packs) has no gang, and must not be taken back to a gang's task. */
  const canJoinGang = (player) => !joinedGang(player) && quest.getStage(player) >= STAGE_READ_BOOK && !quest.isComplete(player);
  const phoenixTask = (player) => !!attr(player, PHOENIX_TASK_ATTRIBUTE) || (isPhoenix(player) && quest.getStage(player) === STAGE_GANG_TASK);
  const blackArmTask = (player) => !!attr(player, BLACKARM_TASK_ATTRIBUTE) || (isBlackArm(player) && quest.getStage(player) === STAGE_GANG_TASK);
  const bankHasItem = (player, itemId) => player.getBanks?.()?.some((bank) => bank && bank.getAmount(itemId) > 0) === true;
  const isBlackArm = (player) => gang(player) === GANG_BLACKARM;
  const hasItem = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const coins = (player) => player.getInventory().getAmount(COINS_ID);

  /** Reldo's directions, or a save that already worked for a gang before they were tracked. */
  const knowsOfGangs = (player) => !!attr(player, DIRECTIONS_ATTRIBUTE) || !!attr(player, PHOENIX_LOCATION_ATTRIBUTE)
    || phoenixTask(player) || blackArmTask(player);

  function phoenixProgress(player) {
    const stage = quest.getStage(player);
    if (joinedGang(player) && isPhoenix(player)) return stage >= STAGE_COMPLETE ? 10 : 9;
    return phoenixTask(player) ? 8 : attr(player, PHOENIX_LOCATION_ATTRIBUTE) ? 4
      : attr(player, DIRECTIONS_ATTRIBUTE) ? 3 : Math.min(stage, STAGE_READ_BOOK);
  }

  function syncGangProgress(player) {
    const stage = quest.getStage(player);
    const packet = player.getPacketSender();
    packet.sendConfig(VARP_SHIELD_OF_ARRAV, phoenixProgress(player));
    packet.sendConfig(VARP_BLACK_ARM_GANG,
      joinedGang(player) && isBlackArm(player) ? stage >= STAGE_COMPLETE ? 4 : 3
        : blackArmTask(player) ? 2 : attr(player, DIRECTIONS_ATTRIBUTE) ? 1 : 0);
    // Current-cache quest state bits read by the client's quest list and by
    // Quest Helper's Shield of Arrav condition checks.
    packet.sendVarbit(SHIELDOFARRAV_VARBIT,
      stage >= STAGE_COMPLETE ? 2 : stage >= STAGE_STARTED ? 1 : 0);
    packet.sendVarbit(RELDO_MET_VARBIT, attr(player, RELDO_MET_ATTRIBUTE) ? 1 : 0);
    packet.sendVarbit(CHARLIE_MET_VARBIT, attr(player, CHARLIE_MET_ATTRIBUTE) ? 1 : 0);
    packet.sendVarbit(CHARLIE_PAID_VARBIT, charliePaid(player) >= CHARLIE_FULL_PAYMENT ? 1 : 0);
    // Hides the Weaponsmaster (5211's multinpc) from whoever killed him for Katrine until the hand-in (BA1072, 1180).
    packet.sendVarbit(WEAPONSMASTER_DEAD_VARBIT, weaponsmasterDead(player) ? 1 : 0);
    packet.sendVarbit(SHIELD_GIVEN_VARBIT, stage < STAGE_CERTIFICATE || !gangChosen(player) ? 0 : isPhoenix(player) ? 1 : 2);
    packet.sendVarbit(STRAVEN_TRAMP_CHAT_VARBIT, attr(player, STRAVEN_TRAMP_CHAT_ATTRIBUTE) ? 1 : 0);
    packet.sendVarbit(STRAVEN_SHIELD_CHAT_VARBIT, attr(player, STRAVEN_SHIELD_CHAT_ATTRIBUTE) ? 1 : 0);
    packet.sendVarbit(LAMP_USED_VARBIT, attr(player, LAMP_ATTRIBUTE) === LAMP_USED ? 1 : 0);
  }

  function weaponsmasterDead(player) {
    return !!attr(player, WEAPONSMASTER_DEAD_ATTRIBUTE);
  }

  function setFlag(player, key) {
    if (attr(player, key)) return;
    player.setAttribute(key, true);
    syncGangProgress(player);
  }

  function showItemBox(player, itemId, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
  }

  function showBox(player, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  }

  function markCharlieMet(player) {
    if (attr(player, CHARLIE_MET_ATTRIBUTE)) return;
    player.setAttribute(CHARLIE_MET_ATTRIBUTE, true);
    syncGangProgress(player);
  }

  function setGang(player, value) {
    player.setAttribute(GANG_ATTRIBUTE, value);
  }

  /** `shield-of-arrav:default-gang` { player, gang: "phoenix" | "black-arm" }: the gang of a completion not played through, for one who has not picked. */
  function defaultGang({ player, gang: name }) {
    if (!player || gangChosen(player) || quest.isComplete(player)) return;
    setGang(player, name === "phoenix" ? GANG_PHOENIX : GANG_BLACKARM);
  }

  function giveItem(player, itemId, message) {
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space.");
      return false;
    }
    player.getInventory().adds(itemId, 1);
    if (message) player.sendMessage(message);
    return true;
  }

  function freeSlots(player) {
    const inventory = player.getInventory();
    if (typeof inventory.getFreeSlots === "function") return inventory.getFreeSlots();
    return inventory.isFull() ? 0 : 1;
  }

  /** Two of the player's half-certificates, which stack. */
  function giveHalfCertificates(player, itemId) {
    if (freeSlots(player) < 1 && !hasItem(player, itemId)) {
      player.sendMessage("You need a free inventory space.");
      return false;
    }
    player.getInventory().adds(itemId, 2);
    return true;
  }

  function ownShieldAndCert(player) {
    if (!gangChosen(player)) return undefined;
    return isPhoenix(player)
      ? { shield: PHOENIX_HALF_ID, half: PHOENIX_CERT_ID }
      : { shield: BLACKARM_HALF_ID, half: BLACKARM_CERT_ID };
  }

  function hasShieldHalf(player) {
    return hasItem(player, PHOENIX_HALF_ID) || hasItem(player, BLACKARM_HALF_ID);
  }

  function hasCertHalf(player) {
    return hasItem(player, PHOENIX_CERT_ID) || hasItem(player, BLACKARM_CERT_ID);
  }

  function handInReport(player, questHandle) {
    if (!phoenixTask(player) || joinedGang(player) || questHandle.getStage(player) !== STAGE_GANG_TASK) return false;
    if (!hasItem(player, REPORT_ID)) return false;
    player.getInventory().deleteNumber(REPORT_ID, 1);
    giveItem(player, KEY_ID);
    // Ours: he is back for a player who had killed him for Katrine and joined the Phoenix Gang instead.
    player.setAttribute(WEAPONSMASTER_DEAD_ATTRIBUTE, false);
    setGang(player, GANG_PHOENIX);
    questHandle.setStage(player, STAGE_JOINED_GANG);
    return true;
  }

  function handInShieldHalf(player, questHandle) {
    const own = ownShieldAndCert(player);
    if (!own || questHandle.getStage(player) !== STAGE_JOINED_GANG) return false;
    if (!hasItem(player, own.shield)) return false;
    // The shield half leaves the slot the stack of half-certificates needs.
    player.getInventory().deleteNumber(own.shield, 1);
    giveHalfCertificates(player, own.half);
    questHandle.setStage(player, STAGE_CERTIFICATE);
    return true;
  }

  function handInCrossbows(player, questHandle) {
    if (!blackArmTask(player) || joinedGang(player) || questHandle.getStage(player) !== STAGE_GANG_TASK) return false;
    if (!hasItem(player, CROSSBOW_ID, 2)) return false;
    player.getInventory().deleteNumber(CROSSBOW_ID, 2);
    player.setAttribute(WEAPONSMASTER_DEAD_ATTRIBUTE, false);
    setGang(player, GANG_BLACKARM);
    questHandle.setStage(player, STAGE_JOINED_GANG);
    return true;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    const own = ownShieldAndCert(player);
    return journalLines({
      stage: stage === STAGE_NOT_STARTED ? "start"
        : stage === STAGE_STARTED ? "book"
        : stage >= STAGE_COMPLETE ? "complete"
        : stage >= STAGE_CERTIFICATE ? "certificate"
        : stage >= STAGE_JOINED_GANG ? "joined"
        : knowsOfGangs(player) ? "gangs" : "read",
      phoenix: isPhoenix(player),
      charlieMet: !!attr(player, CHARLIE_MET_ATTRIBUTE),
      baraekPaid: !!attr(player, PHOENIX_LOCATION_ATTRIBUTE),
      katrineTask: blackArmTask(player),
      stravenTask: phoenixTask(player),
      crossbows: hasItem(player, CROSSBOW_ID, 2),
      shieldHalf: !!own && hasItem(player, own.shield),
      certificate: hasItem(player, CERTIFICATE_ID),
    });
  }

  function reward(player) {
    giveReward(player, COINS_ID, 600);
  }

  function stravenVariant(player) {
    if (joinedGang(player)) {
      if (isBlackArm(player)) return "black-arm-gang-talking-to-straven-after-joining-the-black-arm-gang";
      const complete = quest.getStage(player) >= STAGE_COMPLETE;
      if (!hasKey(api, player, KEY_ID)) {
        return complete ? "post-quest-if-you-lost-the-weapon-store-key" : "phoenix-gang-talking-to-straven-after-losing-the-weapon-store-key";
      }
      return complete ? "post-quest-talking-to-straven-as-a-member-of-the-phoenix-gang" : "phoenix-gang-talking-to-straven-after-joining-the-phoenix-gang";
    }
    return phoenixTask(player)
      ? "phoenix-gang-talking-to-straven-or-opening-the-door-after-accepting-his-task"
      : "phoenix-gang-talking-to-straven-or-attempting-to-open-the-door";
  }

  function selectDialogueVariant({ npcId, player }) {
    const stage = quest.getStage(player);

    if (RELDO_NPC_IDS.has(npcId)) {
      if (tailOfTwoCatsOwnsReldo(player)) return null;
      if (stage === STAGE_NOT_STARTED) {
        // The first-time and "otherwise" branches are sibling conditions in one
        // transcript; remember which one this talk is before they are resolved.
        reldoFirstTalk.set(player, !attr(player, RELDO_MET_ATTRIBUTE));
        return { page: PAGE, variant: "shared-starting-talking-to-reldo" };
      }
      if (stage === STAGE_STARTED) {
        return hasItem(player, BOOK_ID)
          ? { page: PAGE, variant: "shared-starting-talking-to-reldo-before-reading-the-book" }
          : { page: PAGE, variant: "shared-starting-talking-to-reldo-before-finding-the-book" };
      }
      if (stage >= STAGE_READ_BOOK && stage < STAGE_JOINED_GANG) {
        return { page: PAGE, variant: attr(player, DIRECTIONS_ATTRIBUTE)
          ? "shared-starting-talking-to-reldo-after-asking-about-the-gangs"
          : "shared-starting-talking-to-reldo-after-reading-the-book" };
      }
      if (stage >= STAGE_JOINED_GANG && stage < STAGE_COMPLETE && hasShieldHalf(player)) {
        return hasItem(player, PHOENIX_HALF_ID)
          ? { page: PAGE, variant: "phoenix-gang-talking-to-reldo-with-half-of-the-shield" }
          : { page: PAGE, variant: "black-arm-gang-talking-to-reldo-with-half-of-the-shield" };
      }
      // BA1530: from joining on he no longer talks about quests.
      return stage >= STAGE_JOINED_GANG ? { page: PAGE, variant: "shared-starting-talking-to-reldo-after-joining-a-gang" } : null;
    }

    if (BARAEK_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_READ_BOOK && stage < STAGE_JOINED_GANG && knowsOfGangs(player) && !attr(player, PHOENIX_LOCATION_ATTRIBUTE)) {
        return { page: PAGE, variant: "phoenix-gang-talking-to-baraek" };
      }
      return null;
    }

    if (npcId === CHARLIE_NPC_ID) {
      if (isPhoenix(player) && joinedGang(player)) {
        markCharlieMet(player);
        return { page: PAGE, variant: "phoenix-gang-learning-the-location-of-the-black-arm-gang-from-charlie-the-tramp" };
      }
      if (stage === STAGE_GANG_TASK && blackArmTask(player)) {
        markCharlieMet(player);
        return { page: PAGE, variant: "black-arm-gang-talking-to-charlie-the-tramp-after-accepting-katrine-s-task" };
      }
      if (stage >= STAGE_READ_BOOK && attr(player, DIRECTIONS_ATTRIBUTE)) {
        // rsprox 1705: the met bit is set on "You never know..." (renderQuestLine), not here.
        charlieFirstAsk.set(player, !attr(player, CHARLIE_MET_ATTRIBUTE));
        return { page: PAGE, variant: "black-arm-gang-talking-to-charlie-the-tramp" };
      }
      return null;
    }

    // Early gang conversations still need their own page; a null choice falls
    // back to the unrelated Heroes' Guild transcript.
    if (npcId === KATRINE_NPC_ID) {
      if (joinedGang(player)) {
        if (isPhoenix(player)) return { page: PAGE, variant: "phoenix-gang-talking-to-katrine-after-joining-the-phoenix-gang" };
        return { page: PAGE, variant: stage >= STAGE_COMPLETE
          ? "post-quest-talking-to-katrine-as-a-member-of-the-black-arm-gang"
          : "black-arm-gang-talking-to-katrine-after-joining-the-black-arm-gang" };
      }
      return { page: PAGE, variant: blackArmTask(player)
        ? "black-arm-gang-talking-to-katrine-again-after-accepting-her-task"
        : "black-arm-gang-talking-to-katrine" };
    }

    if (npcId === STRAVEN_NPC_ID) return { page: PAGE, variant: stravenVariant(player) };

    if (WEAPONSMASTER_NPC_IDS.has(npcId)) {
      return isPhoenix(player)
        ? { page: PAGE, variant: "phoenix-gang-talking-to-the-weaponsmaster-after-joining-the-phoenix-gang" }
        : { page: PAGE, variant: "black-arm-gang-talking-to-the-weaponsmaster" };
    }

    if (npcId === CURATOR_NPC_ID) {
      if (theGolemOwnsCurator(player)) return null;
      const own = ownShieldAndCert(player);
      if (!own || stage < STAGE_JOINED_GANG || stage >= STAGE_COMPLETE) return null;
      if (stage === STAGE_JOINED_GANG && hasItem(player, own.shield)) {
        return { page: PAGE, variant: "finishing-up-talking-to-curator-haig-halen" };
      }
      if (curatorGivesMoreHalves(player)) {
        return { page: PAGE, variant: "finishing-up-talking-to-the-curator-again-after-giving-him-the-shield-half" };
      }
      return null;
    }

    if (KING_ROALD_NPC_IDS.has(npcId)) {
      if (stage === STAGE_CERTIFICATE && hasItem(player, CERTIFICATE_ID)) {
        return { page: PAGE, variant: KING_CERTIFICATE_VARIANT };
      }
      if (stage >= STAGE_JOINED_GANG && stage < STAGE_COMPLETE && (hasShieldHalf(player) || hasCertHalf(player))) {
        return { page: PAGE, variant: "finishing-up-talking-to-king-roald-without-a-full-certificate" };
      }
      return null;
    }

    return null;
  }

  function answerDialogueCondition({ npcId, player, text, stepId, pages }) {
    // Production always supplies the resolved pages. When they are present, a
    // Shield-specific prose condition must not answer for another NPC page that
    // shares the same wording; direct hook calls without pages keep the legacy
    // single-quest behaviour.
    const onShieldPage = Array.isArray(pages) ? pages.some(entry => entry.page === PAGE) : undefined;
    if (onShieldPage !== false) {
      if (CACHE_FULL_CONDITIONS.has(stepId)) return false;
      if (CACHE_FIND_CONDITIONS.has(stepId)) return shieldHalfWaits(player, CACHE_FIND_CONDITIONS.get(stepId));
      if (CACHE_EMPTY_CONDITIONS.has(stepId)) return !shieldHalfWaits(player, CACHE_EMPTY_CONDITIONS.get(stepId));
    }
    const value = String(text).toLowerCase();

    if (RELDO_NPC_IDS.has(npcId)) {
      // The start menu shows this as a box (warnBeforeStart), so the transcript's line is skipped.
      if (value.includes("combat level is less than 10")) return false;
      if (value.includes("first time ever") || value.includes("otherwise")) {
        const first = reldoFirstTalk.has(player) ? reldoFirstTalk.get(player) : !attr(player, RELDO_MET_ATTRIBUTE);
        return value.includes("first time ever") ? first : !first;
      }
      // The Wise Old Man's message for Reldo (Old man's message, one of his Draynor errands); his page
      // guards that option of his menu with it.
      if (value.includes("has a message for him")) return hasItem(player, api.core.ItemIdentifiers.OLD_MANS_MESSAGE);
      return null;
    }

    if (BARAEK_NPC_IDS.has(npcId)) {
      if (value.includes("doesn't have 20 coins") || value.includes("does not have 20 coins")) return coins(player) < 20;
      if (value.includes("has 20 coins")) return coins(player) >= 20;
      return null;
    }

    if (npcId === CHARLIE_NPC_ID) {
      if (value.includes("combat level is less than 10")) return player.getSkillManager().getCombatLevel() < 10;
      if (onShieldPage === false) return null;
      if (value.includes("does not have coins in their inventory")) return coins(player) <= 0;
      if (value.includes("has coins in their inventory")) return coins(player) > 0;
      if (value.includes("haven't yet paid charlie") || value.includes("hasn't yet paid charlie")) {
        return charliePaid(player) < CHARLIE_FULL_PAYMENT;
      }
      if (value.includes("already paying charlie")) return charliePaid(player) >= CHARLIE_FULL_PAYMENT;
      if (value.includes("first time") || value.includes("otherwise")) {
        const first = charlieFirstAsk.has(player) ? charlieFirstAsk.get(player) : !attr(player, CHARLIE_MET_ATTRIBUTE);
        return value.includes("first time") ? first : !first;
      }
      return null;
    }

    if (npcId === KATRINE_NPC_ID) {
      const crossbows = player.getInventory().getAmount(CROSSBOW_ID);
      if (value.includes("no phoenix crossbows")) return crossbows < 1;
      if (value.includes("one phoenix crossbow")) return crossbows === 1;
      if (value.includes("two phoenix crossbows")) return crossbows >= 2;
      return null;
    }

    if (npcId === STRAVEN_NPC_ID) {
      const report = hasItem(player, REPORT_ID) || bankHasItem(player, REPORT_ID);
      if (value.includes("doesn't have the intel report") || value.includes("does not have the intel report")) return !report;
      if (value.includes("has the intel report")) return report;
      if (value.includes("intel report is in the bank")) return !hasItem(player, REPORT_ID) && bankHasItem(player, REPORT_ID);
      if (value.includes("intel report is in the inventory")) return hasItem(player, REPORT_ID);
      return null;
    }

    if (npcId === CURATOR_NPC_ID && onShieldPage !== false) {
      if (value.includes("is in the phoenix gang")) return isPhoenix(player);
      if (value.includes("is in the black arm gang")) return isBlackArm(player);
      return null;
    }

    if (KING_ROALD_NPC_IDS.has(npcId)) {
      if (value.includes("has a half-certificate")) return hasCertHalf(player);
      if (value.includes("has a shield half")) return hasShieldHalf(player);
      if (value.includes("has no certificate")) return !hasItem(player, CERTIFICATE_ID);
      return null;
    }

    return null;
  }

  /** rsprox 1705: the quest starts on Continue past Reldo's first line after "Of course.". */
  function startQuest(player) {
    if (quest.getStage(player) >= STAGE_STARTED) return;
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, "Shield of Arrav"));
  }

  function handleStartHook({ player, hook }) {
    if (hook === START_HOOK) pendingStart.add(player);
  }

  /** As the captured Vampyre Slayer and Ides of Milk starts: below combat 10 a box before the menu. */
  function warnBeforeStart(event) {
    if (String(event.prompt).includes("Start the Shield of Arrav quest") &&
        (event.player.getSkillManager().getCombatLevel?.() ?? 10) < 10) {
      event.warning = "Before starting this quest, be aware that your combat level is lower than the recommended level of 10.";
    }
  }

  /** Ours: the curator's other talks offer the shield talk first, in its own words. */
  function offerCuratorShield(event) {
    const { player, npcId } = event;
    // Only his general menu: not a question of its own, such as trading a salvaged relic.
    if (npcId !== CURATOR_NPC_ID || !event.options.some((option) => option.text === "Have you any interesting news?")) return;
    if (!ownShieldAndCert(player) || quest.getStage(player) !== STAGE_CERTIFICATE || theGolemOwnsCurator(player)) return;
    event.options = [{ text: CURATOR_SHIELD_OPTION, steps: [{ player: CURATOR_SHIELD_OPTION }] }, ...event.options];
  }

  function askCuratorAboutShield(event) {
    const { player, npcId, option } = event;
    if (npcId !== CURATOR_NPC_ID || option !== CURATOR_SHIELD_OPTION || quest.getStage(player) !== STAGE_CERTIFICATE) return;
    event.end = true;
    // From the player's line: he has already said his greeting.
    startTranscript(api, player, npcId, PAGE, CURATOR_REPLACE_VARIANT, (steps) => steps.slice(1), event.npc ?? null);
  }

  /**
   * "I know who you are!" needs Baraek's directions: offered at varp 145 = 4 (PH1132), not at 3 (BA1115, local
   * 1001349 tick 627). Straven's and Charlie's "other options" leave out the one just asked (PH1308-1324, BA376).
   */
  function trimMenu(event) {
    const { player, npcId } = event;
    if (npcId === KATRINE_NPC_ID && quest.isComplete(player) && !joinedGang(player)) {
      event.options = event.options.filter((option) => !KATRINE_ACCEPTS.has(option.text));
      return;
    }
    if (npcId !== STRAVEN_NPC_ID && npcId !== CHARLIE_NPC_ID) return;
    if (npcId === STRAVEN_NPC_ID && !joinedGang(player) && !attr(player, PHOENIX_LOCATION_ATTRIBUTE)) {
      event.options = event.options.filter((option) => option.text !== "I know who you are!");
    }
    if (event.via === "other" && event.chosen) {
      event.options = event.options.filter((option) => option.text !== event.chosen);
    }
  }

  /** The quest's menu shares Baraek's everyday options with his own page, which answers them (PH917-931). */
  function askBaraek(event) {
    const { player, npcId, option } = event;
    if (!BARAEK_NPC_IDS.has(npcId) || !event.pages?.some((entry) => entry.page === PAGE)) return;
    if (option !== "Can you sell me some furs?" && option !== "Hello! I'm in search of a quest.") return;
    event.end = true;
    startTranscript(api, player, npcId, "Baraek", "standard-dialogue",
      (steps) => steps[0].options.find((entry) => entry.text === option).steps, event.npc ?? null);
  }

  const KATRINE_ACCEPTS = new Set(["Okay, no problem.", "Okay, I'll do it."]);

  function handleGangChoice({ player, npcId, option }) {
    if (!canJoinGang(player)) return;
    if (npcId === KATRINE_NPC_ID && KATRINE_ACCEPTS.has(option)) {
      pendingKatrineTask.add(player);
    }
  }

  function acceptStravenTask(player) {
    if (!canJoinGang(player) || phoenixTask(player)) return;
    player.setAttribute(PHOENIX_TASK_ATTRIBUTE, true);
    quest.setStage(player, STAGE_GANG_TASK);
    syncGangProgress(player);
  }

  function acceptKatrineTask(player) {
    if (!canJoinGang(player)) return;
    player.setAttribute(BLACKARM_TASK_ATTRIBUTE, true);
    quest.setStage(player, STAGE_GANG_TASK);
    syncGangProgress(player);
  }

  const TALKS = new Map([
    ...[...RELDO_NPC_IDS].map((id) => [id, "reldo"]), ...[...BARAEK_NPC_IDS].map((id) => [id, "baraek"]),
    ...[...KING_ROALD_NPC_IDS].map((id) => [id, "king"]),
    [CHARLIE_NPC_ID, "charlie"], [KATRINE_NPC_ID, "katrine"], [STRAVEN_NPC_ID, "straven"], [CURATOR_NPC_ID, "curator"],
  ]);

  /** The recorded chat-head animation of one of the quest's lines. */
  function capturedExpression({ npcId, step, pages }) {
    if (!step || !pages?.some((entry) => entry.page === PAGE)) return undefined;
    const speaker = typeof step.player === "string" ? "player" : "npc";
    const line = step.player ?? step.npc ?? step.text;
    return CHATHEADS[TALKS.get(npcId)]?.[speaker]?.[line] ?? CHATHEADS.search[speaker]?.[line];
  }

  function renderQuestLine(request) {
    if (!request?.player || typeof request.text !== "string") return;
    const { player, text, npcId } = request;
    const expression = capturedExpression(request);
    if (expression !== undefined) request.expression = expression;
    if (RELDO_NPC_IDS.has(npcId) && pendingStart.has(player) && text.startsWith("Well, if you look around for book")) {
      request.after = () => { pendingStart.delete(player); startQuest(player); };
    }
    // rsprox 1705: Katrine's task (varp 146 = 2) lands on Continue past the accepting line.
    if (npcId === KATRINE_NPC_ID && pendingKatrineTask.has(player) && KATRINE_ACCEPTS.has(request.step?.player)) {
      request.after = () => { pendingKatrineTask.delete(player); acceptKatrineTask(player); };
    }
    // rsprox 1705: the met bits are set on these lines, not when the talk opens.
    if (RELDO_NPC_IDS.has(npcId) && text === "Sounds like a very noble goal!" && !attr(player, RELDO_MET_ATTRIBUTE)) {
      request.after = () => { player.setAttribute(RELDO_MET_ATTRIBUTE, true); syncGangProgress(player); };
    }
    if (npcId === CHARLIE_NPC_ID && text.startsWith("You never know") && !attr(player, CHARLIE_MET_ATTRIBUTE)) {
      request.before = () => markCharlieMet(player);
    }
    if (npcId === STRAVEN_NPC_ID) {
      // PH1176: the task (varp 145 = 8) comes as this line shows; PH1306 and 1322 his two chat bits.
      if (text.startsWith("Now, obviously I know nothing")) request.before = () => acceptStravenTask(player);
      if (text.startsWith("This other group?")) request.before = () => setFlag(player, STRAVEN_SHIELD_CHAT_ATTRIBUTE);
      if (text.startsWith("Still, if you really want to go there")) request.before = () => setFlag(player, STRAVEN_TRAMP_CHAT_ATTRIBUTE);
    }
    if (RELDO_NPC_IDS.has(request.npcId) && request.text.startsWith("There are rumours that they are based")) {
      request.before = () => {
        request.player.setAttribute(DIRECTIONS_ATTRIBUTE, true);
        syncGangProgress(request.player);
      };
    }
  }

  function handleDialogueAction(event) {
    const { player, npcId, stepId } = event;

    // The full-certificate transcript marks its final line "end" before the
    // "Congratulations! Quest complete!" action step. The runtime's end marker
    // closes the chain, so let that action run instead of swallowing it.
    if (
      KING_ROALD_NPC_IDS.has(npcId) &&
      event.step?.type === "end" &&
      quest.getStage(player) === STAGE_CERTIFICATE &&
      hasItem(player, CERTIFICATE_ID)
    ) {
      event.handled = true;
      event.end = false;
      return;
    }

    if (!stepId) return;

    if (BARAEK_NPC_IDS.has(npcId) && event.text === BARAEK_COINS_TEXT) {
      if (coins(player) < 20) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(COINS_ID, 20);
      setFlag(player, PHOENIX_LOCATION_ATTRIBUTE);
      event.box = { items: [COINS_PICTURE] };
      return;
    }

    // His own page has the coin as a direction; it shows the same box (rsprox 243/930097).
    if (npcId === CHARLIE_NPC_ID && stepId === CHARLIE_COIN_ACTION && event.text !== CHARLIE_COIN_TEXT) {
      event.handled = true;
      event.steps = [{ type: "message", id: stepId, text: CHARLIE_COIN_TEXT }];
      return;
    }

    if (npcId === CHARLIE_NPC_ID && event.text === CHARLIE_COIN_TEXT) {
      // Rechecked here: the coins may have gone since the condition was answered.
      if (coins(player) <= 0) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(COINS_ID, 1);
      event.box = { items: [ONE_COIN_PICTURE] };
      return;
    }

    if (npcId === CHARLIE_NPC_ID && CHARLIE_PAYMENTS.has(event.text)) {
      const cost = CHARLIE_PAYMENTS.get(event.text);
      if (coins(player) < cost) {
        // Ours: his one-coin gift's answer to empty pockets; nothing records this refusal.
        event.handled = true;
        event.steps = [{ player: "Oh wait. I haven't got any, sorry." },
          { type: "line", speaker: "Charlie the Tramp", text: "Thanks anyway." }, { type: "end" }];
        return;
      }
      player.getInventory().deleteNumber(COINS_ID, cost);
      if (stepId !== CHARLIE_FIRST_FIVE_MESSAGE) player.setAttribute(CHARLIE_PAID_ATTRIBUTE, CHARLIE_FULL_PAYMENT);
      syncGangProgress(player);
      event.box = { items: [COINS_PICTURE] };
      return;
    }

    if (WEAPONSMASTER_NPC_IDS.has(npcId) && stepId === WEAPONMASTER_ATTACK_STEP) {
      if (!isPhoenix(player)) event.npc?.getCombat?.().attack?.(player);
      event.handled = true;
      return;
    }

    if (npcId === STRAVEN_NPC_ID) {
      if (stepId === STRAVEN_SHOW_MESSAGE) {
        event.box = { items: [REPORT_ID] };
        return;
      }
      if (stepId === STRAVEN_KEY_MESSAGE) {
        // PH1281: the report goes, the key comes and the player joins as this box shows.
        if (handInReport(player, quest)) event.box = { items: [KEY_ID] };
        else { event.handled = true; event.end = true; }
        return;
      }
      if (STRAVEN_LOST_KEY_MESSAGES.has(stepId)) {
        if (giveItem(player, KEY_ID)) event.box = { items: [KEY_ID] };
        else { event.handled = true; event.end = true; }
        return;
      }
    }

    if (npcId === KATRINE_NPC_ID && stepId === KATRINE_HANDIN_MESSAGE) {
      if (handInCrossbows(player, quest)) event.box = { items: [CROSSBOW_ID] };
      else { event.handled = true; event.end = true; }
      return;
    }

    if (stepId === BOOKCASE_FIND_MESSAGE) {
      if (!giveItem(player, BOOK_ID)) { event.handled = true; event.end = true; return; }
      player.getPacketSender().sendSound(PICK_UP_SOUND, 1, 0);
      event.box = { items: [BOOK_ID] };
      return;
    }
    if (CACHE_FIND_MESSAGES.has(stepId)) {
      const { half } = CACHE_FIND_MESSAGES.get(stepId);
      if (!giveItem(player, half)) { event.handled = true; event.end = true; return; }
      // A half left in the bank goes as the new one is found (Wiki).
      for (const bank of player.getBanks?.() ?? []) {
        const banked = bank?.getAmount(half) ?? 0;
        if (banked > 0) bank.deleteNumber(half, banked);
      }
      event.box = { items: [half] };
      return;
    }
    if (CACHE_EMPTY_MESSAGES.has(stepId)) {
      event.box = { statement: true };
      return;
    }

    if (npcId === CURATOR_NPC_ID && stepId === CURATOR_SHOW_MESSAGE) {
      const own = ownShieldAndCert(player);
      if (own && hasItem(player, own.shield)) event.box = { items: [own.shield] };
      return;
    }
    if (KING_ROALD_NPC_IDS.has(npcId) && stepId === KING_SHOW_MESSAGE) {
      if (hasItem(player, CERTIFICATE_ID)) event.box = { items: [CERTIFICATE_ID] };
      return;
    }
    if (KING_ROALD_NPC_IDS.has(npcId) && stepId === KING_SHOW_HALF_MESSAGE) {
      event.box = { items: [hasItem(player, PHOENIX_CERT_ID) ? PHOENIX_CERT_ID : BLACKARM_CERT_ID] };
      return;
    }

    if (npcId === CURATOR_NPC_ID) {
      if (stepId === CURATOR_CERT_MESSAGE) {
        const own = ownShieldAndCert(player);
        if (!handInShieldHalf(player, quest)) { event.handled = true; event.end = true; } else event.box = { items: [own.shield, own.half] };
        return;
      }
      if (stepId === CURATOR_REPLACE_MESSAGE) {
        const own = ownShieldAndCert(player);
        if (!own || quest.getStage(player) !== STAGE_CERTIFICATE) {
          event.handled = true;
          return;
        }
        if (!giveHalfCertificates(player, own.half)) { event.handled = true; event.end = true; } else event.box = { items: [own.half, own.half] };
        return;
      }
    }

    if (KING_ROALD_NPC_IDS.has(npcId) && stepId === KING_COMPLETE_ACTION) {
      if (quest.getStage(player) !== STAGE_CERTIFICATE || !hasItem(player, CERTIFICATE_ID)) return;
      player.getInventory().deleteNumber(CERTIFICATE_ID, 1);
      quest.complete(player);
      event.handled = true;
      event.end = true;
    }
  }

  /**
   * The curator is not indexed to the Shield of Arrav page, so his own Talk-to
   * would play The Dig Site. While the player is on the shield half-in, replay
   * the curator's Shield of Arrav variant instead; the action steps then reach
   * the hand-in above with the real curator id and chathead.
   */
  function handleNpcInteraction(event) {
    if (KING_ROALD_NPC_IDS.has(event.npcId)) return talkToKing(event);
    if (event.handled || event.npcId !== CURATOR_NPC_ID) return;
    const action = String(event.definition?.getActions?.()?.[event.clickType - 1] ?? "");
    if (action.toLowerCase() !== "talk-to") return;

    const { player } = event;
    if (theGolemOwnsCurator(player)) return;
    const stage = quest.getStage(player);
    const own = ownShieldAndCert(player);
    if (!own || stage < STAGE_JOINED_GANG || stage >= STAGE_COMPLETE) return;

    if (stage === STAGE_JOINED_GANG && hasItem(player, own.shield)) {
      event.handled = true;
      startTranscript(api, player, CURATOR_NPC_ID, PAGE, CURATOR_SHIELD_VARIANT);
      return;
    }
    if (curatorGivesMoreHalves(player)) {
      event.handled = true;
      startTranscript(api, player, CURATOR_NPC_ID, PAGE, CURATOR_REPLACE_VARIANT);
    }
  }

  /** A lamp destroyed before it was used is the king's to give again (Wiki: Antique lamp (Shield of Arrav)). */
  function talkToKing(event) {
    const { player, npcId } = event;
    const action = String(event.definition?.getActions?.()?.[event.clickType - 1] ?? "");
    if (event.handled || action.toLowerCase() !== "talk-to") return;
    const stage = quest.getStage(player);
    // Not before the quest starts, so the certificate can't hold up another quest's talk with him.
    if (hasItem(player, CERTIFICATE_ID) && stage >= STAGE_STARTED && stage < STAGE_CERTIFICATE) {
      event.handled = true;
      refuseCertificate(player, npcId);
      return;
    }
    if (!quest.isComplete(player) || attr(player, LAMP_ATTRIBUTE) !== LAMP_OWED || hasItem(player, LAMP_ID) || bankHasItem(player, LAMP_ID)) return;
    if (player.getInventory().isFull()) return;
    event.handled = true;
    api.emitCustomEvent("quest-lamps:give", { player, lamp: "SHIELD_OF_ARRAV", count: 1 });
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new NpcDialogue(0, npcId, "Here, citizen. I have this lamp for you."), new PlayerDialogue(1, "Thanks!")));
  }

  /** Wiki: a certificate made from other players' halves earns nothing. */
  function refuseCertificate(player, npcId) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npcId,
      "The name on this certificate isn't yours! I can't give you the reward unless you do the quest yourself!")));
  }

  /** PH1902-1913: the certificate used on the king starts at the player's line about the shield. */
  function showCertificateToKing(event) {
    const npcId = event.npcId ?? event.target?.getId?.();
    if (event.itemId !== CERTIFICATE_ID || !KING_ROALD_NPC_IDS.has(npcId)) return;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE || !hasItem(player, CERTIFICATE_ID)) return;
    event.handled = true;
    if (stage < STAGE_CERTIFICATE) refuseCertificate(player, npcId);
    else startTranscript(api, player, npcId, PAGE, KING_CERTIFICATE_VARIANT,
      (steps) => steps.find((step) => step.options)?.options[0].steps, event.npc ?? event.target ?? null);
  }

  /** Wiki: it can't be banked. One banked earlier can still be taken out. */
  function refuseLampBanking(event) {
    if (event.item?.getId?.() !== LAMP_ID) return;
    event.allow = false;
    if (!event.quiet) event.player.sendMessage("A magical force prevents you from banking this item!");
  }

  function lampUsed({ player, itemId }) {
    if (itemId !== LAMP_ID) return;
    player.setAttribute(LAMP_ATTRIBUTE, LAMP_USED);
    syncGangProgress(player);
  }

  /** One lamp's experience per player: a second one (kept on a grave while the king gave another) does nothing. */
  function allowLamp(event) {
    if (event.itemId === LAMP_ID && attr(event.player, LAMP_ATTRIBUTE) === LAMP_USED) event.allowed = false;
  }

  /** Fill the wiki transcript's "[player name]" blanks in Reldo's lines. */
  function fillReldoPlayerName(request) {
    if (!request?.player || typeof request.text !== "string") return;
    if (!RELDO_NPC_IDS.has(request.npcId)) return;
    if (!request.text.includes("[player name]")) return;
    request.text = request.text.replace(/\[player name\]/gi, request.player.getDisplayName());
  }

  function handleLogin({ player }) {
    // Finished before the lamp was tracked, and still has it: the king replaces that one too.
    if (quest.isComplete(player) && attr(player, LAMP_ATTRIBUTE) === 0 && (hasItem(player, LAMP_ID) || bankHasItem(player, LAMP_ID))) {
      player.setAttribute(LAMP_ATTRIBUTE, LAMP_OWED);
    }
    syncGangProgress(player);
  }

  function handleStageChanged({ player, key }) {
    if (key === "shield_of_arrav") syncGangProgress(player);
  }

  function readBook(event) {
    if (event.itemId !== BOOK_ID) return;
    const option = String(event.option ?? "").toLowerCase();
    if (!option.includes("read")) return;
    if (!hasItem(event.player, BOOK_ID)) return;
    openBook(event.player, "The Shield of Arrav", BOOK_PAGES);
    if (quest.getStage(event.player) === STAGE_STARTED) {
      quest.setStage(event.player, STAGE_READ_BOOK);
    }
    event.handled = true;
  }

  function readCertificate(event) {
    if (event.itemId !== CERTIFICATE_ID || String(event.option).toLowerCase() !== "read" || !hasItem(event.player, CERTIFICATE_ID)) return;
    event.player.getPacketSender().sendInterface(CERTIFICATE_INTERFACE)
      .sendString(CERTIFICATE_TEXT, (CERTIFICATE_INTERFACE << 16) | 3);
    event.handled = true;
  }

  function readReport(event) {
    if (event.itemId !== REPORT_ID || String(event.option).toLowerCase() !== "read" || !hasItem(event.player, REPORT_ID)) return;
    const packet = event.player.getPacketSender();
    REPORT_LINES.forEach((line, index) => packet.sendString(line, (NOTE_INTERFACE << 16) | (NOTE_FIRST_LINE + index)));
    packet.sendInterface(NOTE_INTERFACE);
    event.handled = true;
  }

  function closeModal({ player }) {
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** Every kind of Ironman; the server has no other accounts that can't trade. */
  function tradeRestricted(player) {
    const query = { player, mode: "none" };
    api.emitCustomEvent("ironman:mode", query);
    return query.mode !== "none";
  }

  function inspectQuestItem(event) {
    if (String(event.option).toLowerCase() !== "inspect") return;
    const { player, itemId } = event;
    if (!hasItem(player, itemId)) return;
    const restricted = tradeRestricted(player);
    const giveByUsing = `${restricted ? "Although your account is restricted from trading" : "If you're working with a player who's restricted from trading"}, you can still give them this item by <col=7f0000>using</col> it on them.`;
    if (itemId === PHOENIX_CERT_ID || itemId === BLACKARM_CERT_ID) {
      if (hasItem(player, PHOENIX_CERT_ID) && hasItem(player, BLACKARM_CERT_ID)) {
        api.sendMultiChatboxPrompt(player, "Combine the two half-certificates?",
          "Yes.", () => combineCertificateHalves({ player, usedItemId: PHOENIX_CERT_ID, usedWithItemId: BLACKARM_CERT_ID }),
          "No.", () => {});
      } else {
        showItemBox(player, itemId, `It's half of a certificate for claiming a reward from King Roald. ${giveByUsing}`);
      }
    } else if (itemId === KEY_ID) {
      showItemBox(player, itemId, `It's the key to the Phoenix Gang's weapons store. ${giveByUsing}`);
    } else if (itemId === CROSSBOW_ID) {
      showItemBox(player, itemId, restricted
        ? "It's a crossbow used by members of the Phoenix Gang. Although your account is restricted from trading, you can still give this item to another player by <col=7f0000>using</col> it on them."
        : "If you need to give this item to a player who's restricted from trading, you can give them the item by using it on them.");
    } else return;
    event.handled = true;
  }

  function combineCertificateHalves(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(PHOENIX_CERT_ID) || !pair.has(BLACKARM_CERT_ID)) return;
    if (!hasItem(player, PHOENIX_CERT_ID) || !hasItem(player, BLACKARM_CERT_ID)) return;
    event.handled = true;
    // Two stacks that both stay leave no slot for the certificate.
    if (freeSlots(player) < 1 && hasItem(player, PHOENIX_CERT_ID, 2) && hasItem(player, BLACKARM_CERT_ID, 2)) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    player.getInventory().deleteNumber(PHOENIX_CERT_ID, 1);
    player.getInventory().deleteNumber(BLACKARM_CERT_ID, 1);
    player.getInventory().adds(CERTIFICATE_ID, 1);
    player.getPacketSender().sendSound(COMBINE_SOUND, 1, 0);
    showItemBox(player, CERTIFICATE_ID, "You combine the two halves to make a complete certificate.");
  }

  /** Ours: the report used on Straven starts the talk that hands it in. */
  function handReportToStraven(event) {
    if (event.itemId !== REPORT_ID) return;
    if ((event.npcId ?? event.target?.getId?.()) !== STRAVEN_NPC_ID) return;
    const { player } = event;
    if (!phoenixTask(player) || joinedGang(player) || !hasItem(player, REPORT_ID)) return;
    event.handled = true;
    startTranscript(api, player, STRAVEN_NPC_ID, PAGE, stravenVariant(player), undefined, event.npc ?? event.target ?? null);
  }

  /** Local 1001353 tick 471: the key used on the door unlocks it as Open does. */
  function useKeyOnDoor(event) {
    const { player, itemId, object, objectId } = event;
    if (itemId !== KEY_ID || objectId !== WEAPON_STORE_DOOR_ID || !hasItem(player, KEY_ID)) return;
    event.handled = true;
    if (outsideDoor(player, object)) unlockStore(player, object, "You unlock the door using the key you're carrying.");
    else api.emitCustomEvent("door:open", { player, object, handled: false });
  }

  // These quest items can be traded between players despite their cache exchange flag.
  function allowTradeItem(event) {
    if (HANDOVER_ITEM_IDS.has(event.item.getDefinition().unNote())) event.allowed = true;
  }

  // Players restricted from trading can still use the quest items on each other.
  function handleItemOnPlayer(event) {
    const { player, target, itemId } = event;
    if (!HANDOVER_ITEM_IDS.has(itemId)) return;
    if (!target?.getInventory || !hasItem(player, itemId)) return;
    const label = itemId === KEY_ID ? "key" : itemId === CROSSBOW_ID ? "crossbow" : "certificate";
    event.handled = true;
    api.sendMultiChatboxPrompt(player, `Drop your ${label} for ${target.getDisplayName()} to take?`,
      "Yes", () => {
        if (!hasItem(player, itemId)) return;
        const location = player.getLocation().clone();
        if (player.getPrivateArea() !== target.getPrivateArea() || !target.getLocation().isWithinDistance(location, 1)) return;
        const stack = groundItems.registerLocation(target, new Item(itemId, 1), location);
        groundItems.cameFrom(player, stack);
        player.getInventory().deleteNumber(itemId, 1);
        player.sendMessage(`${target.getDisplayName()} can now take the item from the ground.`);
        target.sendMessage(`<col=ef1020>${player.getDisplayName()} has dropped something for you to take.</col>`);
      },
      "No", () => {});
  }

  function handleObjectInteraction(event) {
    const option = String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "").toLowerCase();
    const { player, objectId } = event;

    if (objectId === BOOKCASE_ID && option.includes("search")) {
      // Without the book to find it is an ordinary bookcase (ScenerySearch). BA144: the book is there again
      // after it has been read and dropped.
      if (quest.getStage(player) < STAGE_STARTED || hasItem(player, BOOK_ID)) return;
      searchBookcase(player);
      event.handled = true;
      return;
    }
    if (objectId === PLAQUE_ID && option === "read") {
      player.getPacketSender().sendInterface(PLAQUE_INTERFACE);
      event.handled = true;
      return;
    }
    const cache = [PHOENIX_CACHE, BLACKARM_CACHE].find((entry) => objectId === entry.shut || objectId === entry.open);
    if (cache && (option.includes("open") || option.includes("search"))) {
      openCache(player, event.object, cache);
      event.handled = true;
    }
  }

  /** Whether the player is on the street side of a gang's door (for the hideout, Straven's side). */
  function outsideDoor(player, object) {
    const y = player.getLocation().getY();
    const doorY = object.getLocation().getY();
    const id = object.getId();
    return id === WEAPON_STORE_DOOR_ID ? y >= doorY : id === BLACKARM_DOOR_ID ? y < doorY : y > doorY;
  }

  /** BA1049-1050: the message on reaching the door, which opens a tick later. */
  function unlockStore(player, object, message) {
    if (unlockingStore.has(player)) return;
    unlockingStore.add(player);
    player.sendMessage(message);
    TaskManager.submit(new CountdownTask(null, 1, () => {
      unlockingStore.delete(player);
      if (!player.isRegistered() || !player.getLocation().isWithinDistance(object.getLocation(), 1) || !outsideDoor(player, object)) return;
      api.emitCustomEvent("door:open", { player, object, handled: false });
    }));
  }

  /** Who may open a gang's door, asked before Doors.plugin.js lets them through (PASS_THROUGH_GATES). Leaving is free. */
  function handleGangDoor(request) {
    const { player, objectId, object } = request;
    if (request.handled || ![WEAPON_STORE_DOOR_ID, BLACKARM_DOOR_ID, PHOENIX_HIDEOUT_DOOR_ID].includes(objectId)) return;
    if (!outsideDoor(player, object)) return;
    if (objectId === WEAPON_STORE_DOOR_ID) {
      if (hasKey(api, player, KEY_ID)) {
        unlockStore(player, object, player.getInventory().contains(KEY_ID)
          ? "You unlock the door using the key you're carrying." : "You use your keyring to unlock the door.");
        request.handled = true;
        return;
      }
      refuseDoor(player, "The door is securely locked.");
    } else if (objectId === BLACKARM_DOOR_ID) {
      if (isBlackArm(player) && joinedGang(player)) return;
      // The Wiki's: a box for Phoenix members, a chat message before joining. BA653 has the box for a player on
      // Katrine's task.
      if (isPhoenix(player) && joinedGang(player)) refuseDoor(player, "The door is securely locked.");
      else {
        player.getPacketSender().sendSound(LOCKED_SOUND, 1, 0);
        player.sendMessage("This door seems to be locked from the inside.");
      }
    } else {
      if (isPhoenix(player) && joinedGang(player)) return;
      stravenStopsPlayer(player);
    }
    request.handled = true;
  }

  function refuseDoor(player, text) {
    player.getPacketSender().sendSound(LOCKED_SOUND, 1, 0);
    showBox(player, text);
  }

  /** Opening the hideout's door starts Straven's talk, without the player's question (PH1180, local 1001349 tick 640). */
  function stravenStopsPlayer(player) {
    const straven = [...(api.getWorld()?.getNpcs?.() ?? [])].find((npc) => npc?.getId?.() === STRAVEN_NPC_ID) ?? null;
    startTranscript(api, player, STRAVEN_NPC_ID, PAGE, stravenVariant(player),
      (steps) => steps[0]?.player === "What's through that door?" ? steps.slice(1) : steps, straven);
  }

  function handleNpcDeath({ killer, npc, npcId }) {
    if (!killer || !npc || !groundItems) return;
    const location = npc.getLocation?.() ?? npc.getSpawnLocation?.();
    if (!location) return;

    if (JONNY_NPC_IDS.has(npcId)) {
      if (!phoenixTask(killer) || joinedGang(killer) || quest.getStage(killer) !== STAGE_GANG_TASK) return;
      if (hasItem(killer, REPORT_ID)) return;
      // PH1234: the killer's alone, never public.
      groundItems.registerLocation(killer, new Item(REPORT_ID, 1), location, killer.getPrivateArea(), { goesGlobal: false, despawnDelay: 200 });
      killer.sendMessage("<col=ef1020>Untradeable drop: Intel report</col>");
      return;
    }
    // Ours: only while Katrine's task is open, as her hand-in is the only thing seen to bring him back.
    if (WEAPONSMASTER_NPC_IDS.has(npcId) && blackArmTask(killer) && !joinedGang(killer)) {
      // Once this death's other handlers have run: they still look him up as the killer sees him.
      queueMicrotask(() => setFlag(killer, WEAPONSMASTER_DEAD_ATTRIBUTE));
    }
  }

  class WeaponsStoreArea extends Area {
    /** The Weaponsmaster is spawned as his nameless multinpc, and the Wiki's combat stats are under his visible id. */
    postEnter(character) {
      if (!character.isNpc() || character.getId() !== WEAPONSMASTER_REFERENCE_NPC_ID) return;
      const shown = NpcDefinition.forId(NpcIdentifiers.WEAPONSMASTER);
      character.setCombatOverride({ stats: shown.getStats(), maxHit: shown.getMaxHit(), attackSpeed: shown.getAttackSpeed() });
    }

    canAttack(attacker, target) {
      if (!attacker.isPlayer() || !WEAPONSMASTER_NPC_IDS.has(target.getId?.())) return null;
      if (joinedGang(attacker) && isPhoenix(attacker) && !quest.isComplete(attacker)) {
        attacker.sendMessage("He's a fellow Phoenix Gang member.");
        return false;
      }
      return null;
    }
  }

  function protectPhoenixCrossbows(event) {
    if (event.source === "telegrab") return; // Wiki (Weaponsmaster): either gang can take them by the spell.
    if (event.groundItem?.getItem?.()?.getId?.() !== CROSSBOW_ID) return;
    const tile = event.groundItem.getPosition();
    if (tile.getZ() !== 1 || tile.getX() < 3242 || tile.getX() > 3253 || tile.getY() < 3380 || tile.getY() > 3390) return;
    // Gone for this player until Katrine has the crossbows.
    if (weaponsmasterDead(event.player)) return;
    const weaponsmaster = [...(api.getWorld()?.getNpcs?.() ?? [])].find((npc) =>
      WEAPONSMASTER_NPC_IDS.has(npc?.getId?.()) && npc.getHitpoints() > 0 && !npc.isDyingFunction());
    if (!weaponsmaster) return;
    event.handled = true;
    if (joinedGang(event.player) && isPhoenix(event.player)) {
      weaponsmaster.forceChat("Hey! That's Straven's! He won't like you messing with that!");
      return;
    }
    weaponsmaster.forceChat("Stop! Thief!");
    weaponsmaster.getCombat().attack(event.player);
  }

  function searchBookcase(player) {
    if (player.getInventory().isFull()) {
      player.sendMessage("You need a free inventory space.");
      return;
    }
    startTranscript(api, player, RELDO_REFERENCE_NPC_ID, PAGE, "shared-starting-searching-the-right-bookcase");
  }

  /** Whether this gang's half is there for the player to find. */
  function shieldHalfWaits(player, cache) {
    return quest.getStage(player) === STAGE_JOINED_GANG && gangChosen(player) && isPhoenix(player) === cache.phoenix
      && !hasItem(player, cache.half);
  }

  /** PH1353-1356, BA1238-1241: it opens a tick after the click, shows its contents and shuts two ticks later. */
  function openCache(player, object, cache) {
    if (openingCache.has(player)) return;
    openingCache.add(player);
    const location = object.getLocation().clone();
    const packet = player.getPacketSender();
    const swap = (id) => packet.sendObject(new GameObject(id, location.clone(), object.getType(), object.getFace(), null));
    player.performAnimation(new Animation(OPEN_CACHE_ANIMATION, 10));
    packet.sendSound(cache.openSound, 1, 10);
    TaskManager.submit(new CountdownTask(null, 1, () => {
      openingCache.delete(player);
      if (!player.isRegistered() || !player.getLocation().isWithinDistance(location, 2)) return;
      swap(cache.open);
      packet.sendSound(cache.findSound, 1, 45);
      if (shieldHalfWaits(player, cache) && player.getInventory().isFull()) showItemBox(player, cache.half, cache.fullText);
      else startTranscript(api, player, cache.npc, PAGE, cache.variant);
      TaskManager.submit(new CountdownTask(null, 2, () => {
        // Any floor: the open loc stays in the client's scene. Further away the scene has been rebuilt.
        const here = player.getLocation();
        if (player.isRegistered() && Math.abs(here.getX() - location.getX()) <= 32 && Math.abs(here.getY() - location.getY()) <= 32) swap(cache.shut);
      }));
    }));
  }

  // The 3 November 2026 update's quest XP: lamps (plugins/items/QuestRewardLamps.plugin.js) (Wiki: Update:Quest Month Kick Off, TFA Tweaks & More),
  // paid on completion; held back for a completion not played through (experience: false).
  function grantCompletionLamps(player, _quest, options = {}) {
    if (options.experience === false) return;
    player.setAttribute(LAMP_ATTRIBUTE, LAMP_OWED);
    api.emitCustomEvent("quest-lamps:give", { player, lamp: "SHIELD_OF_ARRAV", count: 1 });
  }

  function rewardOnCompletion(player, completed, options) {
    reward(player, completed, options);
    grantCompletionLamps(player, completed, options);
  }

  quest = registerQuest(api, {
    key: "shield_of_arrav",
    name: "Shield of Arrav",
    varpId: VARP_SHIELD_OF_ARRAV,
    varbitId: SHIELDOFARRAV_VARBIT,
    varbitValue: stage => stage >= STAGE_COMPLETE ? 2 : stage >= STAGE_STARTED ? 1 : 0,
    varpValue: (stage, player) => phoenixProgress(player),
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 124],
    questPoints: 1,
    otherRewards: ["An Antique Lamp", "600 Coins"],
    xpRewards: [],
    scrollItemId: SCROLL_ITEM_ID,
    buildJournal,
    journalAsSent: true,
    onReward: rewardOnCompletion,
  });

  api.persistAttribute(DIRECTIONS_ATTRIBUTE, false);
  api.persistAttribute(PHOENIX_TASK_ATTRIBUTE, false);
  api.persistAttribute(BLACKARM_TASK_ATTRIBUTE, false);
  api.persistAttribute(WEAPONSMASTER_DEAD_ATTRIBUTE, false);
  api.persistAttribute(STRAVEN_TRAMP_CHAT_ATTRIBUTE, false);
  api.persistAttribute(STRAVEN_SHIELD_CHAT_ATTRIBUTE, false);
  api.persistAttribute(LAMP_ATTRIBUTE, 0);
  api.persistAttribute(GANG_ATTRIBUTE);
  api.persistAttribute(PHOENIX_LOCATION_ATTRIBUTE);
  api.persistAttribute(CHARLIE_PAID_ATTRIBUTE, 0);
  api.persistAttribute(CHARLIE_MET_ATTRIBUTE, false);
  api.persistAttribute(RELDO_MET_ATTRIBUTE, false);

  groundItems = api.getItemOnGroundManager();

  api.onNpcDialogueVariant(selectDialogueVariant);
  api.onNpcDialogueCondition(answerDialogueCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:menu", warnBeforeStart);
  api.onCustomEvent("npc-dialogue:menu", trimMenu);
  api.onCustomEvent("npc-dialogue:menu", offerCuratorShield);
  api.onCustomEvent("npc-dialogue:choice", askCuratorAboutShield);
  api.onCustomEvent("npc-dialogue:choice", handleGangChoice);
  api.onCustomEvent("npc-dialogue:choice", askBaraek);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:line", fillReldoPlayerName);
  api.onCustomEvent("npc-dialogue:line", renderQuestLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onNpcInteraction(handleNpcInteraction);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("shield-of-arrav:default-gang", defaultGang);
  api.onItemAction(readBook);
  api.onItemAction(inspectQuestItem);
  api.onItemAction(readCertificate);
  api.onItemAction(readReport);
  api.onInterfaceActionButton([(PLAQUE_INTERFACE << 16) | 3, (NOTE_INTERFACE << 16) | 3], closeModal);
  api.onInterfaceActionButton([(CERTIFICATE_INTERFACE << 16) | 4], closeModal);
  api.onItemOnItem(combineCertificateHalves);
  api.onItemOnNpc(handReportToStraven);
  api.onItemOnNpc(showCertificateToKing);
  api.onCustomEvent("quest-lamps:use", allowLamp);
  api.onCustomEvent("quest-lamps:used", lampUsed);
  api.onItemOnObject(useKeyOnDoor);
  api.onItemOnPlayer(handleItemOnPlayer);
  api.onCanBankItem(refuseLampBanking);
  api.onCustomEvent("trade:item-eligibility", allowTradeItem);
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("door:toggle", handleGangDoor);
  api.onNpcDeath(handleNpcDeath);
  api.onGroundItemPickup(protectPhoenixCrossbows);
  api.registerArea(new WeaponsStoreArea([new Boundary(3242, 3253, 3380, 3390, 1)]));
};
